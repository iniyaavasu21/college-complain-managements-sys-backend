
import { Router } from "express";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import { unlink } from "fs/promises";
import Complaint from "../models/Complaint.js";
import requireStaff from "../middleware/requireStaff.js";

const router = Router();
const uploadDir = path.resolve("uploads");

const allowed =
  /^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime))$/;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
    cb(null, `${crypto.randomUUID()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024, files: 4 },
  fileFilter: (_req, file, cb) => {
    if (allowed.test(file.mimetype)) cb(null, true);
    else cb(new Error("Only image and video files are allowed."));
  }
});

const categories = [
  "Staff",
  "Infrastructure",
  "Academics",
  "Hostel",
  "Transport",
  "Food",
  "Harassment / Safety",
  "Other"
];

const validStatuses = [
  "Pending",
  "Under Review",
  "Action Taken",
  "Resolved"
];

const hashCode = (code) =>
  crypto.createHash("sha256").update(code).digest("hex");

// SUBMIT COMPLAINT
router.post("/", upload.array("evidence", 4), async (req, res, next) => {
  try {
    const { title, category, submittedBy, description } = req.body;

    if (
      !title?.trim() ||
      !description?.trim() ||
      !categories.includes(category) ||
      !["Student", "Staff"].includes(submittedBy)
    ) {
      return res.status(400).json({
        message: "Please complete all required fields with valid values."
      });
    }

    // Generate a private code for the person submitting the complaint.
    const closeCode = crypto.randomBytes(16).toString("hex");

    const evidence = (req.files || []).map(file => ({
      originalName: path.basename(file.originalname).slice(0, 150),
      filename: file.filename,
      mimeType: file.mimetype,
      size: file.size
    }));

    const complaint = await Complaint.create({
      title: title.trim(),
      category,
      submittedBy,
      description: description.trim(),
      evidence,
      closeTokenHash: hashCode(closeCode)
    });

    res.status(201).json({
      message: "Your anonymous complaint has been submitted.",
      closeCode,
      complaint: {
        _id: complaint._id,
        title: complaint.title,
        category: complaint.category,
        submittedBy: complaint.submittedBy,
        status: complaint.status,
        createdAt: complaint.createdAt
      }
    });
  } catch (error) {
    next(error);
  }
});

// GET COMPLAINTS
router.get("/", async (req, res, next) => {
  try {
    const { category, status, search, page = 1 } = req.query;
    const filter = {};

    if (categories.includes(category)) {
      filter.category = category;
    }

    if (validStatuses.includes(status)) {
      filter.status = status;
    }

    if (search?.trim()) {
      const term = search.trim().slice(0, 80);
      filter.$or = [
        { title: { $regex: term, $options: "i" } },
        { description: { $regex: term, $options: "i" } }
      ];
    }

    const currentPage = Math.max(1, Math.min(1000, Number(page) || 1));

    const [complaints, total, counts] = await Promise.all([
      Complaint.find(filter)
        .sort({ createdAt: -1 })
        .skip((currentPage - 1) * 12)
        .limit(12)
        .lean(),

      Complaint.countDocuments(filter),

      Complaint.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    res.json({
      complaints: complaints.map(c => ({
        ...c,
        evidence: (c.evidence || []).map(e => ({
          ...e,
          url: `/uploads/${e.filename}`
        }))
      })),
      total,
      page: currentPage,
      pages: Math.ceil(total / 12),
      stats: counts.reduce(
        (acc, item) => ({
          ...acc,
          [item._id]: item.count
        }),
        {}
      )
    });
  } catch (error) {
    next(error);
  }
});

// STAFF UPDATES COMPLAINT STATUS
router.patch("/:id/status", requireStaff, async (req, res, next) => {
  try {
    const { status, actionNote = "" } = req.body;

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        message: "Invalid complaint status."
      });
    }

    if (typeof actionNote !== "string" || actionNote.length > 2000) {
      return res.status(400).json({
        message: "Action note must be under 2000 characters."
      });
    }

    const complaint = await Complaint.findByIdAndUpdate(
      req.params.id,
      {
        status,
        actionNote: actionNote.trim(),
        updatedAt: new Date()
      },
      { new: true, runValidators: true }
    );

    if (!complaint) {
      return res.status(404).json({
        message: "Complaint not found."
      });
    }

    // Resolved complaints remain saved until the user closes them.
    res.json({
      message: "Complaint updated successfully.",
      complaint
    });
  } catch (error) {
    next(error);
  }
});

// USER CLOSES A RESOLVED COMPLAINT
router.post("/:id/close", async (req, res, next) => {
  try {
    const { closeCode } = req.body;

    if (typeof closeCode !== "string" || !/^[a-f0-9]{32}$/i.test(closeCode)) {
      return res.status(400).json({
        message: "Please enter a valid closing code."
      });
    }

    const complaint = await Complaint.findById(req.params.id)
      .select("+closeTokenHash");

    if (!complaint) {
      return res.status(404).json({
        message: "Complaint not found. It may already have been closed."
      });
    }

    if (complaint.status !== "Resolved") {
      return res.status(400).json({
        message: "You can close a complaint only after it is resolved."
      });
    }

    if (!complaint.closeTokenHash) {
      return res.status(403).json({
        message: "This complaint does not have a closing code. Please contact staff."
      });
    }

    const suppliedHash = hashCode(closeCode);

    const storedBuffer = Buffer.from(complaint.closeTokenHash, "hex");
    const suppliedBuffer = Buffer.from(suppliedHash, "hex");

    if (
      storedBuffer.length !== suppliedBuffer.length ||
      !crypto.timingSafeEqual(storedBuffer, suppliedBuffer)
    ) {
      return res.status(403).json({
        message: "Incorrect closing code."
      });
    }

    const evidenceFiles = (complaint.evidence || []).map(file =>
      path.join(uploadDir, path.basename(file.filename))
    );

    // Permanently delete the complaint from MongoDB.
    await Complaint.deleteOne({ _id: complaint._id });

    // Delete associated evidence files from the uploads folder.
    await Promise.allSettled(
      evidenceFiles.map(filePath => unlink(filePath))
    );

    res.json({
      message: "Complaint permanently closed and deleted."
    });
  } catch (error) {
    next(error);
  }
});

export default router;
