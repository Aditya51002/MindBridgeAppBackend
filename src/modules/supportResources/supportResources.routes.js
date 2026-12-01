import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { validateBody } from '../../middleware/validate.middleware.js';

const nearbySchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  radiusMeters: z.number().int().min(1000).max(20000),
  categories: z.array(z.enum(['counselling', 'mental_health', 'student_support'])).min(1),
});

const router = Router();
router.post('/nearby', validateBody(nearbySchema), async (req, res, next) => {
  try {
    if (!env.GOOGLE_PLACES_API_KEY) {
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'The support-resource provider is unavailable. Please try again later.');
    }
    const { latitude, longitude, radiusMeters, categories } = req.body;
    const query = categories.join(' OR ');
    let response;
    try {
      response = await fetch(`https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${latitude},${longitude}&radius=${radiusMeters}&keyword=${encodeURIComponent(query)}&key=${env.GOOGLE_PLACES_API_KEY}`);
    } catch {
      throw new AppError(502, 'BAD_GATEWAY', 'The support-resource provider is unavailable. Please try again later.');
    }
    if (!response.ok) throw new AppError(502, 'BAD_GATEWAY', 'The support-resource provider is unavailable. Please try again later.');
    const body = await response.json();
    if (body.status !== 'OK' && body.status !== 'ZERO_RESULTS') {
      throw new AppError(502, 'BAD_GATEWAY', 'The support-resource provider is unavailable. Please try again later.');
    }
    res.json({
      success: true,
      message: 'Nearby resources retrieved successfully',
      data: { resources: body.results ?? [] },
    });
  } catch (err) {
    next(err);
  }
});
export default router;
