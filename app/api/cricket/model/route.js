import { NextResponse } from 'next/server';
import { calculateCricketProjection } from '../../../lib/cricketModel';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const projection = calculateCricketProjection(body);
    return NextResponse.json({ projection });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Cricket model failed' }, { status: 400 });
  }
}
