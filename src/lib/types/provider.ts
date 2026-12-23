/** Shape of a provider card shown in customer lists. */
export type Category = string;

export interface Provider {
  id: string;
  name: string;
  category: Category;
  role: "Professional" | "Angel";
  avatar: string;
  /** `profiles.avatar_style` (picture shown without a photo). */
  avatarStyle?: string | null;
  rating: number;
  reviews: number;
  yearsExp: number;
  jobs: number;
  hourlyRate: number;
  bio: string;
  languages: string[];
  areas: string[];
  badges: string[];
  trustScore: number;
  gender: "male" | "female" | null;
  gallery: string[];
  featured?: boolean;
}
