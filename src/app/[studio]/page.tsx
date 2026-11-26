import { notFound } from "next/navigation";
import { STUDIOS, getStudioById } from "@/config/studios";
import { getToolsByStudio } from "@/config/tools-registry";
import { StudioView } from "@/components/studio/StudioView";

export function generateStaticParams() {
  return STUDIOS.map((s) => ({ studio: s.id }));
}

export default async function StudioPage({
  params,
}: {
  params: Promise<{ studio: string }>;
}) {
  const { studio: studioSlug } = await params;
  const studio = getStudioById(studioSlug);
  if (!studio) notFound();

  const tools = getToolsByStudio(studio.id);
  return <StudioView studio={studio} tools={tools} />;
}
