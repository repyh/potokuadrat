import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AlbumDetailView } from "@/features/admin/album-detail-view";
import { getAlbumService } from "@/server/albums/runtime";
import { requireUser } from "@/server/auth/session";
import { getShareAdminService } from "@/server/shares/runtime";

export const metadata: Metadata = {
  title: "Album — Potokuadrat",
};

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function AdminAlbumDetailPage({ params }: PageProps) {
  const [{ id }, session] = await Promise.all([params, requireUser()]);
  const actor = { userId: session.user.id, role: session.user.role };

  const detail = await getAlbumService().detail(actor, id);
  if (!detail) {
    notFound();
  }

  const [shares, photosResult] = await Promise.all([
    getShareAdminService().list(actor, id),
    getAlbumService().photos(actor, id),
  ]);

  if (!photosResult) {
    notFound();
  }

  return (
    <AlbumDetailView
      detail={detail}
      shares={shares}
      initialPhotos={photosResult.photos}
      now={new Date().getTime()}
    />
  );
}
