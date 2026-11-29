import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Conference Programme | Himalayan Green Energy Expo 2027",
  description: 'Conference sessions, themes and schedule at the Himalayan Green Energy Expo 2027, 17–19 January 2027, Bhrikutimandap, Kathmandu.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
