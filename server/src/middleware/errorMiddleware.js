/**
 * Central error handler. Any error passed to next(err) — or thrown inside an
 * asyncHandler-wrapped controller — ends up here and is returned as JSON.
 */
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let status = err.statusCode || 500;
  let message = err.message || 'Server Error';

  // Multer: file too large / wrong type
  if (err.name === 'MulterError') {
    status = 400;
    if (err.code === 'LIMIT_FILE_SIZE') message = 'Image is too large (max 5 MB)';
  }
  if (message.startsWith('Only image files')) status = 400;

  // Mongoose: invalid ObjectId in the URL
  if (err.name === 'CastError') {
    status = 400;
    message = `Invalid ${err.path}`;
  }

  // Mongoose: schema validation failed
  if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(', ');
  }

  // MongoDB: unique index violated
  if (err.code === 11000) {
    status = 400;
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    message = `That ${field} is already in use`;
  }

  if (status === 500) console.error(err.stack || err);

  res.status(status).json({
    success: false,
    message,
    error: process.env.NODE_ENV === 'development' ? err.stack : undefined,
  });
};

module.exports = errorHandler;
