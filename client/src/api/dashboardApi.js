import { request, ApiError } from './api';

export { ApiError };

/** Dashboard numbers of the logged-in user's company (GET /api/dashboard). */
export async function getDashboard() {
  const response = await request('/dashboard');
  return response.data;
}
