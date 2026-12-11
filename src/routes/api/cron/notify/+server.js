import { handleNotifyCron } from '$lib/notify.js';

export const config = { maxDuration: 30 };
export const GET = ({ request }) => handleNotifyCron(request);
