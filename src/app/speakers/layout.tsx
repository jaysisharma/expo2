import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Speakers | MAW presents Himalayan Green Energy Expo 2027",
  description: 'Meet the speakers and panelists at MAW presents Himalayan Green Energy Expo 2027 conference in Kathmandu.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
