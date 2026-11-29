import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Contact Us | Himalayan Green Energy Expo 2027",
  description: 'Contact the Himalayan Green Energy Expo secretariat for stall bookings, sponsorship, delegate registration and media enquiries.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
