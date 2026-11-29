import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/**
 * 旧パスを統合ログインへリダイレクト（LIFF Endpoint を後から変えられるよう旧 URL も維持）。
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/admin/login/external") {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login/line";
    url.searchParams.delete("line");
    return NextResponse.redirect(url);
  }

  if (pathname === "/admin/login/internal") {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.searchParams.delete("invite");
    url.searchParams.delete("line");
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/login/external", "/admin/login/internal"],
};
