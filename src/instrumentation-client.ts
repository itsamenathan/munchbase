// Next.js runs this before hydration, so before its router listens for Back.
import { installPopstateInterceptor } from "@/lib/popstate-interceptor";

installPopstateInterceptor();
