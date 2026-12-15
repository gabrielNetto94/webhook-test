import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createBin } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST() {
  try {
    const id = crypto.randomUUID();
    const bin = await createBin(id);
    return NextResponse.json(bin, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Failed to create bin:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
