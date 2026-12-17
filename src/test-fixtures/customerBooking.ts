import { cairoWallTime } from "@/lib/pricing/servicePackages";
import type { TeachingCapabilityOption } from "@/lib/tutoring/teachingCapabilities";

export const bookingPreviewServices = [
  {
    id: "booking-hourly",
    name_ar: "جليسة أطفال بالساعة",
    name_en: "Hourly babysitting",
    pricing_model: "hourly",
    duration_min: 120,
    fixed_start_time: null,
    category: { slug: "babysitting" },
    rate: 250,
  },
  {
    id: "booking-day",
    name_ar: "يوم كامل",
    name_en: "Full day",
    pricing_model: "fixed",
    duration_min: 480,
    fixed_start_time: null,
    category: { slug: "babysitting" },
    rate: 1400,
  },
  {
    id: "booking-night",
    name_ar: "ليلا",
    name_en: "Overnight",
    pricing_model: "fixed",
    duration_min: 360,
    fixed_start_time: "18:00:00",
    category: { slug: "babysitting" },
    rate: 900,
  },
  {
    id: "booking-tutoring",
    name_ar: "دروس خصوصية",
    name_en: "Tutoring",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    category: { slug: "tutoring" },
    rate: 450,
  },
];

export const bookingPreviewCapability: TeachingCapabilityOption = {
  id: "booking-math-60",
  providerId: "p1",
  serviceId: "booking-tutoring",
  curriculumId: "egypt",
  levelId: "grade-1",
  subjectCode: "math",
  subjectNameEn: "Math",
  subjectNameAr: "رياضيات",
  curriculumCode: "egypt",
  curriculumNameEn: "Egyptian",
  curriculumNameAr: "مصري",
  levelCode: "grade-1",
  levelNameEn: "Grade 1",
  levelNameAr: "الصف الأول",
  durationMin: 60,
  price: 450,
  status: "approved",
  maxSessionDurationMin: 120,
};

/** Exact live-hook query keys, local preview fixtures only. */
