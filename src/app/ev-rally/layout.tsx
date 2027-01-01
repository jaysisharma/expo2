import type { Metadata } from "next";
import { Poppins } from "next/font/google";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Green Drive Carnival — EV Rally Registration | MAW presents Himalayan Green Energy Expo 2027",
  description:
    "Register your electric car or two-wheeler for the Green Drive Carnival: World Heritage to Hydro Heritage. Saturday, 9 January 2027 (Poush 25, 2083), Bhrikutimandap to Pharping Hydropower Station.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className={poppins.className}>{children}</div>;
}
