import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Networking Dinner | MAW presents Himalayan Green Energy Expo 2027",
  description: 'Join industry leaders, investors and policymakers at MAW presents Himalayan Green Energy Expo 2027 Networking Dinner.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
