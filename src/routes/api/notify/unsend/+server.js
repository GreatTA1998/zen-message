import { handleNotifyUnsend } from '$lib/notify.js';

export const config = { maxDuration: 30 };
export const POST = ({ request }) => handleNotifyUnsend(request);
