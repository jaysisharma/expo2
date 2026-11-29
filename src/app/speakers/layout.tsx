import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Speakers | Himalayan Green Energy Expo 2027",
  description: 'Meet the speakers and panelists at the Himalayan Green Energy Expo 2027 conference in Kathmandu.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
