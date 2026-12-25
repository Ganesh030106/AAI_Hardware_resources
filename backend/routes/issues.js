// ==========================================
//         ISSUE REQUESTS ROUTES
// ==========================================
// Provides issue request management for hardware problems reported by employees

const express = require("express");
const router = express.Router();
const IssueRequest = require("../model/IssueRequest");
const Hardware = require("../model/hardware");
const HardwareIssue = require("../model/HardwareIssue");
const User = require("../model/users");

// ==========================================
//      GET ALL ISSUE REQUESTS WITH FILTERING
// ==========================================
// GET /api/issues?page=1&limit=5&search=&dept=&priority=
router.get("/", async (req, res) => {
	try {
		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 5;
		const search = req.query.search || "";
		const dept = req.query.dept || "";
		const priority = req.query.priority || "";
		const skip = (page - 1) * limit;

		// Build filter object
		let filter = {};

		// Search filter - search across multiple fields
		if (search) {
			// First, find users matching name or department
			const matchingUsers = await User.find({
				$or: [
					{ name: { $regex: search, $options: "i" } },
					{ dept: { $regex: search, $options: "i" } }
				]
			});
			const matchingEmpIds = matchingUsers.map(u => u.emp_id);

			// Also find hardware matching the search
			const matchingHardware = await Hardware.find({
				$or: [
					{ name: { $regex: search, $options: "i" } },
					{ asset_id: { $regex: search, $options: "i" } }
				]
			});
			const matchingAssetIds = matchingHardware.map(h => h.asset_id);

			// Build the search filter
			filter.$or = [
				{ emp_id: { $in: matchingEmpIds } },
				{ asset_id: { $in: matchingAssetIds } },
				{ emp_id: { $regex: search, $options: "i" } },
				{ asset_id: { $regex: search, $options: "i" } },
				{ issue: { $regex: search, $options: "i" } }
			].filter(f => {
				const value = Object.values(f)[0];
				return value !== undefined && !(Array.isArray(value) && value.length === 0);
			});
		}

		// Department filter
		if (dept) {
			const deptUsers = await User.find({ dept: { $regex: `^${dept}$`, $options: "i" } });
			const deptEmpIds = deptUsers.map(u => u.emp_id);
			if (filter.$or) {
				filter = { $and: [{ $or: filter.$or }, { emp_id: { $in: deptEmpIds } }] };
				delete filter.$or;
			} else {
				filter.emp_id = { $in: deptEmpIds };
			}
		}

		// Priority filter
		if (priority) {
			if (filter.$and) {
				filter.$and.push({ priority: priority });
			} else if (filter.$or) {
				filter = { $and: [{ $or: filter.$or }, { priority: priority }] };
				delete filter.$or;
			} else {
				filter.priority = priority;
			}
		}

		// Fetch issues with pagination and total count in parallel
		const [issues, total] = await Promise.all([
			IssueRequest.find(filter)
				.sort({ created_at: -1 })
				.skip(skip)
				.limit(limit)
				.lean(),
			IssueRequest.countDocuments(filter)
		]);

		// Batch-fetch employee and hardware details
		const empIds = [...new Set(issues.map((i) => i.emp_id).filter(Boolean))];
		const assetIds = [...new Set(issues.map((i) => i.asset_id).filter(Boolean))];

		const [users, hardwares] = await Promise.all([
			empIds.length ? User.find({ emp_id: { $in: empIds } }).select("emp_id name dept").lean() : [],
			assetIds.length ? Hardware.find({ asset_id: { $in: assetIds } }).select("asset_id name").lean() : []
		]);

		const userMap = Object.fromEntries(users.map((u) => [u.emp_id, u]));
		const hardwareMap = Object.fromEntries(hardwares.map((h) => [h.asset_id, h.name]));

		const enrichedIssues = issues.map((issue) => {
			const user = userMap[issue.emp_id];
			return {
				_id: issue._id,
				emp_id: issue.emp_id,
				emp_name: user ? user.name : "Unknown",
				emp_dept: user ? user.dept : "Unknown",
				asset_id: issue.asset_id,
				asset_name: hardwareMap[issue.asset_id] || "Unknown",
				category: issue.category,
				issue: issue.issue,
				priority: issue.priority,
				technician_status: issue.technician_status,
				description: issue.description,
				created_at: issue.created_at,
				aianalysis: issue.aianalysis || null
			};
		});

		res.json({
			issues: enrichedIssues,
			total: total,
			page: page,
			limit: limit
		});
	} catch (err) {
		console.error("❌ Error fetching issues:", err);
		res.status(500).json({ message: err.message });
	}
});

// ==========================================
//      GET FILTER OPTIONS FOR ISSUES
// ==========================================
// GET /api/issues/filter-options
router.get("/filter-options", async (req, res) => {
	try {
		// Get unique departments
		const depts = await User.distinct("dept");

		// Get unique priorities
		const priorities = await IssueRequest.distinct("priority");

		res.json({
			departments: depts || [],
			priorities: priorities || []
		});
	} catch (err) {
		console.error("❌ Error fetching filter options:", err);
		res.status(500).json({ message: err.message });
	}
});

// ==========================================
//      UPDATE ISSUE PRIORITY
// ==========================================
// PUT /api/issues/:id/priority
router.put("/:id/priority", async (req, res) => {
	try {
		const { priority } = req.body;
		const issue = await IssueRequest.findByIdAndUpdate(
			req.params.id,
			{ priority },
			{ new: true }
		);
		res.json(issue);
	} catch (err) {
		console.error("Error updating priority:", err);
		res.status(500).json({ message: err.message });
	}
});

// ==========================================
//      UPDATE ISSUE TECHNICIAN STATUS
// ==========================================
// PUT /api/issues/:id/technician-status
router.put("/:id/technician-status", async (req, res) => {
	try {
		const { technician_status } = req.body;
		const issue = await IssueRequest.findByIdAndUpdate(
			req.params.id,
			{ technician_status },
			{ new: true }
		);
		res.json(issue);
	} catch (err) {
		console.error("Error updating technician status:", err);
		res.status(500).json({ message: err.message });
	}
});

// ==========================================
//      GET ISSUE STATISTICS (FOR CHARTS)
// ==========================================
// GET /api/issues/stats
router.get("/stats", async (req, res) => {
	try {
		// 1. Issues by Category (Top 5)
		const categoryStats = await IssueRequest.aggregate([
			{
				$group: {
					_id: "$category",
					count: { $sum: 1 }
				}
			},
			{ $sort: { count: -1 } },
			{ $limit: 5 }
		]);

		// 2. Issues by Priority
		const priorityStats = await IssueRequest.aggregate([
			{
				$group: {
					_id: { $toLower: "$priority" },
					count: { $sum: 1 }
				}
			}
		]);

		res.json({
			categoryStats,
			priorityStats
		});

	} catch (err) {
		console.error("❌ Issue Stats API Error:", err);
		res.status(500).json({ message: err.message });
	}
});

module.exports = router;
