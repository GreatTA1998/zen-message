import { handleGroups } from '$lib/groups.js';

export const config = { maxDuration: 30 };
export const POST = ({ request }) => handleGroups(request);
