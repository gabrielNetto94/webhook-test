import { WebhookInspector } from '@/components/WebhookInspector';

export default async function ViewBinPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <WebhookInspector key={id} binId={id} />;
}
