import { Timestamp } from "firebase/firestore";

export interface Gift {
  id?: string;
  name: string;
  price: number | string;
  category: string;
  subCategory?: string;
  tier?: "free" | "premium";
  imageURL: string;
  iconURL: string;
  /** Optional frame shown around the owner's avatar in the room viewer line. */
  frameUrl?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}
