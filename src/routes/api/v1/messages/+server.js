import { handleMessagesPost } from '$lib/messagesApi.js';

export const config = { maxDuration: 60 };
export const POST = ({ request }) => handleMessagesPost(request);
