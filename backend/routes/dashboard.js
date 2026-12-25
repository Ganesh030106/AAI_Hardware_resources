
// ==========================================
//         DASHBOARD ROUTES
// ==========================================
const express = require("express");
const router = express.Router();
const HardwareRequest = require("../model/HardwareRequest");
const Hardware = require("../model/hardware");
const User = require("../model/users");

// ==========================================
//      DASHBOARD STATISTICS ENDPOINT
// ==========================================
router.get("/stats", async (req, res) => {
    try {
        // 1-4. Run independent counters, recent activity, and aggregations in parallel
        const [
            totalRequests,
            pendingRequests,
            rejectedRequests,
            allocatedRequests,
            recentRequests,
            topAssetsRaw,
            statusDistribution
        ] = await Promise.all([
            HardwareRequest.countDocuments(),
            HardwareRequest.countDocuments({ status: { $regex: /^pending$/i } }),
            HardwareRequest.countDocuments({ status: { $regex: /^rejected$/i } }),
            HardwareRequest.countDocuments({ status: { $regex: /^allocated$/i } }),
            HardwareRequest.find().sort({ order_date: -1 }).limit(5).lean(),
            HardwareRequest.aggregate([
                { $group: { _id: "$asset_id", count: { $sum: 1 } } },
                { $sort: { count: -1 } },
                { $limit: 5 }
            ]),
            HardwareRequest.aggregate([
                {
                    $group: {
                        _id: { $toLower: "$status" },
                        count: { $sum: 1 }
                    }
                }
            ])
        ]);

        // --- Data Enrichment (Join Names) ---
        
        // Collect IDs for lookup
        const empIds = [...new Set(recentRequests.map(r => r.emp_id).filter(Boolean))];
        const assetIds = [...new Set([...recentRequests.map(r => r.asset_id), ...topAssetsRaw.map(t => t._id)].filter(Boolean))];

        // Parallel DB Fetch
        const [users, hardwares] = await Promise.all([
            empIds.length ? User.find({ emp_id: { $in: empIds } }).select("emp_id name").lean() : [],
            assetIds.length ? Hardware.find({ asset_id: { $in: assetIds } }).select("asset_id name model").lean() : []
        ]);

        // Create Lookup Maps
        const userMap = {};
        users.forEach(u => userMap[u.emp_id] = u.name);

        const hardwareMap = {};
        hardwares.forEach(h => {
    hardwareMap[h.asset_id] = `${h.name} - ${h.model}`;});


        // Enrich Recent Requests
        const enrichedRequests = recentRequests.map(req => ({
            ...req,
            asset_name: hardwareMap[req.asset_id] || req.asset_id,
            employee_name: userMap[req.emp_id] || req.emp_id
        }));

        // Enrich Top Assets for Chart
        const enrichedTopAssets = topAssetsRaw.map(item => ({
            asset_name: hardwareMap[item._id] || item._id,
            count: item.count
        }));

        res.json({
            total: totalRequests,
            pending: pendingRequests,
            rejected: rejectedRequests,
            allocated: allocatedRequests,
            recent_activity: enrichedRequests,
            chart_top_assets: enrichedTopAssets,
            chart_status_dist: statusDistribution
        });

    } catch (err) {
        console.error("❌ Dashboard API Error:", err);
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;