import { createFileRoute } from "@tanstack/react-router";
import { WeekPage } from "@/components/week/week-page";

export const Route = createFileRoute("/week")({ component: WeekPage });
