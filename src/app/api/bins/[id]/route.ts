import { NextResponse } from 'next/server';
import { getBin } from '@/lib/db';
import { isValidUuidV4 } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(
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

    return NextResponse.json(bin, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Failed to fetch bin:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
