import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createBin } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST() {
  try {
    const id = crypto.randomUUID();
    const bin = await createBin(id);
    return NextResponse.json(bin, { status: 201 });
  } catch (error) {
    console.error('Failed to create bin:', error);
    const message =
      error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
