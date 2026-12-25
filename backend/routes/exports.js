const express = require("express");
const router = express.Router();
const HardwareRequest = require("../model/HardwareRequest");
const Hardware = require("../model/hardware");
const User = require("../model/users");

// ==========================================
//      GET EXPORT DATA
// ==========================================
// GET /api/export/data?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get("/data", async (req, res) => {
	try {
		const { from, to } = req.query;

		// Build query filter
		let filter = {};

		// Support single-boundary ranges and use local start/end-of-day
		if (from || to) {
			let start = from ? new Date(`${from}T00:00:00`) : new Date("1970-01-01T00:00:00");
			let end = to ? new Date(`${to}T23:59:59.999`) : new Date();

			// Guard against invalid dates
			if (isNaN(start.getTime()) || isNaN(end.getTime())) {
				return res.status(400).json({ success: false, message: "Invalid date range." });
			}

			filter.order_date = { $gte: start, $lte: end };
		}

		// Fetch hardware requests
		const requests = await HardwareRequest.find(filter).sort({ order_date: -1 }).lean();

		// Batch-fetch hardware names and user info
		const assetIds = [...new Set(requests.map((r) => r.asset_id).filter(Boolean))];
		const empIds = [...new Set(requests.map((r) => r.emp_id).filter(Boolean))];

		const [hardwares, users] = await Promise.all([
			assetIds.length ? Hardware.find({ asset_id: { $in: assetIds } }).select("asset_id name").lean() : [],
			empIds.length ? User.find({ emp_id: { $in: empIds } }).select("emp_id name dept").lean() : []
		]);

		const hardwareMap = Object.fromEntries(hardwares.map((h) => [h.asset_id, h.name]));
		const userMap = Object.fromEntries(users.map((u) => [u.emp_id, u]));

		const exportData = requests.map((req) => {
			const user = userMap[req.emp_id];
			return {
				request_id: req.request_id || "N/A",
				emp_id: req.emp_id || "N/A",
				emp_name: user ? user.name : "N/A",
				emp_dept: user ? user.dept : "N/A",
				asset_id: req.asset_id || "N/A",
				asset_name: hardwareMap[req.asset_id] || "N/A",
				quantity: req.quantity || 1,
				status: req.status || "N/A",
				order_date: req.order_date ? new Date(req.order_date).toLocaleDateString() : "N/A"
			};
		});

		res.status(200).json({
			success: true,
			message: "Export data retrieved successfully",
			count: exportData.length,
			data: exportData
		});

	} catch (err) {
		console.error("❌ Error fetching export data:", err);
		res.status(500).json({
			success: false,
			message: "Server error while fetching export data",
			error: err.message
		});
	}
});

module.exports = router;
