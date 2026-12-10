import { parseHeroGridVariation } from "@/components/landing/hero-grid-variations";
import { Landing } from "@/components/landing/landing";

/**
 * Query parameters for testing: `grid-variation=1`..`10` selects the opening
 * hero grid animation.
 */
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{
    "grid-variation"?: string | string[];
  }>;
}) {
  const { "grid-variation": gridVariationParam } = await searchParams;
  const gridVariation = parseHeroGridVariation(gridVariationParam);
  return <Landing gridVariation={gridVariation} />;
}
