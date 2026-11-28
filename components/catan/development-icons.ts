import { Coins, Lightbulb, Route, Shield, Trophy, type LucideIcon } from "lucide-react";
import type { Development } from "@/lib/catan";

export const DEVELOPMENT_ICONS = {
  knight: Shield,
  road_building: Route,
  plenty: Lightbulb,
  monopoly: Coins,
  victory: Trophy,
} satisfies Record<Development, LucideIcon>;
