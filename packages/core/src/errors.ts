export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export const notFound = (what = 'Not found') => new AppError(404, 'not_found', what);
export const forbidden = () => new AppError(403, 'forbidden', 'You do not have access to this resource');
export const unauthorized = () => new AppError(401, 'unauthorized', 'Sign in required');
export const badRequest = (message: string, code = 'bad_request') => new AppError(400, code, message);
export const tooMany = () => new AppError(429, 'rate_limited', 'Too many requests. Try again shortly.');
