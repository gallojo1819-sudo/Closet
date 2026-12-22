import { createFileRoute } from "@tanstack/react-router";
import { BuyCheckPage } from "@/components/buy-check/buy-check-page";

export const Route = createFileRoute("/buy-check")({ component: BuyCheckPage });
