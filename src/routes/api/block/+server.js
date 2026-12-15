import { handleBlock } from '$lib/blocks.js';

export const config = { maxDuration: 30 };
export const POST = ({ request }) => handleBlock(request);
