// One pure contract for the app, static export and backend validation. The
// backend owns the file so its standalone Docker build includes it too.
export * from '../../backend/src/shared/attendance-page';
