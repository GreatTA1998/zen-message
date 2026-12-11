import { handleDigestCron } from '$lib/digestCron.js';

export const config = { maxDuration: 30 };
export const GET = ({ request }) => handleDigestCron(request);
