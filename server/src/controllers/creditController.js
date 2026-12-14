const MCZone = require('../models/MCZone');
const { calculateCredits, CRITICALITY_MULTIPLIERS } = require('../utils/creditCalculator');
const { asyncHandler } = require('../utils/helpers');

/** Nearest municipal zone within 5 km of a point, or null. */
const findNearbyZone = (lat, lng) => MCZone.findOne({
    location: {
        $near: {
            $geometry: { type: 'Point', coordinates: [parseFloat(lng), parseFloat(lat)] },
            $maxDistance: 5000
        }
    }
});

// @desc    Get credit estimate
// @route   GET /api/credits/estimate
// @access  Public
exports.getEstimate = asyncHandler(async (req, res) => {
    const { 
        weightKg, 
        wasteType, 
        submissionType, 
        participantCount, 
        lat,
        lng
    } = req.query;

    if (!weightKg || !wasteType || !submissionType) {
        return res.status(400).json({
            success: false,
            message: 'Please provide weightKg, wasteType and submissionType'
        });
    }

    // 1. Determine Area Criticality
    let areaCriticality = 'low';
    let zoneName = 'Default Zone';

    if (lat && lng) {
        const zone = await findNearbyZone(lat, lng);

        if (zone) {
            areaCriticality = zone.criticality;
            zoneName = zone.name;
        }
    }

    // 2. Calculate
    const result = calculateCredits({
        weightKg: parseFloat(weightKg),
        wasteType,
        submissionType,
        areaCriticality,
        participantCount: parseInt(participantCount) || 1
    });

    res.json({
        success: true,
        data: {
            ...result,
            zone: {
                name: zoneName,
                criticality: areaCriticality
            }
        }
    });
});

// @desc    Get zone criticality
// @route   GET /api/zones/criticality
// @access  Public
exports.getZoneCriticality = asyncHandler(async (req, res) => {
    const { lat, lng } = req.query;

    if (!lat || !lng) {
        return res.status(400).json({
            success: false,
            message: 'Please provide lat and lng'
        });
    }

    const zone = await findNearbyZone(lat, lng);

    if (!zone) {
        return res.json({
            success: true,
            data: {
                name: 'Standard Area',
                criticality: 'low',
                multiplier: 1.0
            }
        });
    }

    res.json({
        success: true,
        data: {
            name: zone.name,
            criticality: zone.criticality,
            multiplier: CRITICALITY_MULTIPLIERS[zone.criticality]
        }
    });
});
