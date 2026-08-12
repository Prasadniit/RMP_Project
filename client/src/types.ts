export type Report = { id: number; report_date: string; title: string; description?: string; pdf_path?: string };
export type Station = { id: number; city: string; station_name: string; address: string; pdf_path?: string };
export type SiteContent = { about_text: string; contact_address: string; contact_email: string; contact_phone: string; slider_images: string[] };
