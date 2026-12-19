import type { APIRoute } from 'astro';
import { getGuests, createGuest } from '../../../utils/guests';

function isAdmin(locals: App.Locals): boolean {
  const { userId } = locals.auth();
  const adminId = import.meta.env.ADMIN_USER_ID;
  return !!userId && !!adminId && userId === adminId;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const GET: APIRoute = async () => {
  try {
    const guests = await getGuests();
    return new Response(JSON.stringify(guests), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    // Public endpoint: keep database details in the server log, not the response.
    console.error('GET /api/guests failed:', err);
    return new Response(JSON.stringify({ error: 'Failed to load guests' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const POST: APIRoute = async ({ locals, request }) => {
  try {
    if (!isAdmin(locals)) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    }

    const formData = await request.formData();
    const name = formData.get('name') as string;
    const bio = formData.get('bio') as string;
    const shortBio = formData.get('shortBio') as string | null;
    const episodeTitle = formData.get('episodeTitle') as string | null;
    const episodeUrl = formData.get('episodeUrl') as string | null;
    const initials = formData.get('initials') as string | null;
    const imageFile = formData.get('headshot') as File | null;

    if (!name || !bio) {
      return new Response(JSON.stringify({ error: 'Name and bio are required' }), { status: 400 });
    }
    if (episodeUrl?.trim() && !/^https?:\/\//.test(episodeUrl.trim())) {
      return new Response(JSON.stringify({ error: 'Episode URL must start with http(s)://' }), { status: 400 });
    }

    let headshot: string | null = null;
    if (imageFile && imageFile.size > 0) {
      if (!ALLOWED_IMAGE_TYPES.includes(imageFile.type)) {
        return new Response(JSON.stringify({ error: 'Unsupported image type' }), { status: 400 });
      }
      const buffer = await imageFile.arrayBuffer();
      const base64 = Buffer.from(buffer).toString('base64');
      headshot = `data:${imageFile.type};base64,${base64}`;
    }

    const guest = await createGuest({
      name,
      bio,
      shortBio: shortBio?.trim() || null,
      episodeTitle: episodeTitle?.trim() || null,
      episodeUrl: episodeUrl?.trim() || null,
      initials: initials || undefined,
      headshot,
    });

    return new Response(JSON.stringify(guest), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return new Response(JSON.stringify({ error: message }), { status: 500 });
  }
};
