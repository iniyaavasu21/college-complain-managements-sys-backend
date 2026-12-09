
import mongoose from "mongoose";

const complaintSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  category: {
    type: String,
    required: true,
    enum: [
      "Staff", "Infrastructure", "Academics", "Hostel",
      "Transport", "Food", "Harassment / Safety", "Other"
    ]
  },
  submittedBy: {
    type: String,
    required: true,
    enum: ["Student", "Staff"]
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 5000
  },
  status: {
    type: String,
    enum: ["Pending", "Under Review", "Action Taken", "Resolved"],
    default: "Pending"
  },
  evidence: [
    {
      originalName: String,
      filename: String,
      mimeType: String,
      size: Number
    }
  ],
  actionNote: {
    type: String,
    default: "",
    maxlength: 2000
  },
  closeTokenHash: {
    type: String,
    select: false
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true,
  versionKey: false
});

export default mongoose.model("Complaint", complaintSchema);
