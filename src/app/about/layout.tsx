import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About the Expo | Himalayan Green Energy Expo 2027",
  description: "The story of the Himalayan Green Energy Expo: four editions of Nepal's clean energy trade show, its organisers IPPAN and Event Solution, and the 5th edition in Kathmandu.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
