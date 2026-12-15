import { NextResponse } from 'next/server';
import { deleteAllRequests, getBin, getBinAndRequests } from '@/lib/db';
import { isValidUuidV4 } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!isValidUuidV4(id)) {
      return NextResponse.json(
        { error: 'Endpoint not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const url = new URL(request.url);
    const afterParam = url.searchParams.get('after');
    const limitParam = url.searchParams.get('limit');

    if (afterParam !== null) {
      const trimmedAfter = afterParam.trim();
      const afterSeq = Number(trimmedAfter);
      if (
        trimmedAfter === '' ||
        !Number.isInteger(afterSeq) ||
        afterSeq < 0 ||
        !Number.isSafeInteger(afterSeq)
      ) {
        return NextResponse.json(
          { error: 'Invalid after parameter' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const result = await getBinAndRequests(id, { afterSeq });
      if (!result) {
        return NextResponse.json(
          { error: 'Endpoint not found' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        { requests: result.requests },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    let limit = 200;
    if (limitParam !== null) {
      const parsedLimit = Number(limitParam);
      if (Number.isFinite(parsedLimit)) {
        limit = Math.min(200, Math.max(1, Math.trunc(parsedLimit)));
      }
    }

    const result = await getBinAndRequests(id, { limit });
    if (!result) {
      return NextResponse.json(
        { error: 'Endpoint not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { bin: result.bin, requests: result.requests },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Failed to list requests:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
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
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const bin = await getBin(id);
    if (!bin) {
      return NextResponse.json(
        { error: 'Endpoint not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const deleted = await deleteAllRequests(id);
    return NextResponse.json(
      { ok: true, deleted },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Failed to clear requests:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
