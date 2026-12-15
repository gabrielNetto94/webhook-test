import { NextResponse } from 'next/server';
import { deleteAllRequests, getBin, listRequests } from '@/lib/db';
import { isValidUuidV4 } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!isValidUuidV4(id)) {
      return NextResponse.json(
        { error: 'Endpoint not found' },
        { status: 404 }
      );
    }

    const bin = await getBin(id);
    if (!bin) {
      return NextResponse.json(
        { error: 'Endpoint not found' },
        { status: 404 }
      );
    }

    const url = new URL(request.url);
    const afterParam = url.searchParams.get('after');
    const limitParam = url.searchParams.get('limit');

    if (afterParam !== null) {
      const afterSeq = Number(afterParam);
      if (!Number.isInteger(afterSeq) || afterSeq < 0) {
        return NextResponse.json(
          { error: 'Invalid after parameter' },
          { status: 400 }
        );
      }
      const requests = await listRequests(id, { afterSeq });
      return NextResponse.json({ requests }, { status: 200 });
    }

    let limit = 200;
    if (limitParam !== null) {
      const parsedLimit = Number(limitParam);
      if (Number.isFinite(parsedLimit)) {
        limit = Math.min(200, Math.max(1, Math.trunc(parsedLimit)));
      }
    }

    const requests = await listRequests(id, { limit });
    return NextResponse.json({ requests }, { status: 200 });
  } catch (error) {
    console.error('Failed to list requests:', error);
    const message =
      error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!isValidUuidV4(id)) {
      return NextResponse.json(
        { error: 'Endpoint not found' },
        { status: 404 }
      );
    }

    const bin = await getBin(id);
    if (!bin) {
      return NextResponse.json(
        { error: 'Endpoint not found' },
        { status: 404 }
      );
    }

    const deleted = await deleteAllRequests(id);
    return NextResponse.json({ ok: true, deleted }, { status: 200 });
  } catch (error) {
    console.error('Failed to clear requests:', error);
    const message =
      error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
