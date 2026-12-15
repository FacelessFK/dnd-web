import { notFound } from 'next/navigation';

import { MapBenchmark } from './map-benchmark';

export const dynamic = 'force-dynamic';

/**
 * ROADMAP M4 renderer benchmark. A development tool, not a product surface:
 * a production build serves it only when ENABLE_MAP_BENCHMARK=1.
 * Driven by `apps/web/scripts/map-benchmark.mjs`.
 */
export default function MapBenchmarkPage() {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ENABLE_MAP_BENCHMARK !== '1'
  ) {
    notFound();
  }

  return <MapBenchmark />;
}
