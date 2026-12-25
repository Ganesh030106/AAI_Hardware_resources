//hardwareRequest.js
const mongoose = require("mongoose");

const requestSchema = new mongoose.Schema({
  request_id: Number,
  asset_id: String,
  emp_id: String,
  quantity: Number,
  status: {
    type: String,
    enum: ["allocated", "rejected"],
    default: "allocated"
  },
  order_date: {
    type: Date,
    default: Date.now
  },
}, {
  versionKey: false,
  collection: "hardware_requests"
});

requestSchema.index({ emp_id: 1, order_date: -1 });
requestSchema.index({ order_date: -1 });
requestSchema.index({ asset_id: 1 });
requestSchema.index({ status: 1 });

module.exports = mongoose.model("hardware_requests", requestSchema,);
