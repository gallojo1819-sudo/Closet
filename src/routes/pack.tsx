import { createFileRoute } from "@tanstack/react-router";
import { PackPage } from "@/components/trip/pack-page";

export const Route = createFileRoute("/pack")({ component: PackPage });
