import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Exhibitor Directory | Himalayan Green Energy Expo 2027",
  description: 'Companies exhibiting at the Himalayan Green Energy Expo 2027: hydropower, solar, storage, EV and clean technology suppliers.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
