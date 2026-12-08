export const isPublic = (status: string) => status === 'published';

export const isArticleLive = (a: { status: string; publishedOn: string | null }, today: string) =>
  isPublic(a.status) && !!a.publishedOn && a.publishedOn <= today;

export const imageVisible = (m: { rights: string } | null | undefined, preview: boolean) =>
  !!m && (m.rights === 'approved' || preview);
