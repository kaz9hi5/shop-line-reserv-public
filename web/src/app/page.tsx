import { redirect } from "next/navigation";

export default function HomePage({
  searchParams,
}: {
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
  const hasReservationFlag = searchParams?.reservation !== undefined;

  if (hasReservationFlag) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams ?? {})) {
      if (key === "reservation") continue;
      if (Array.isArray(value)) {
        for (const item of value) params.append(key, item);
      } else if (typeof value === "string") {
        params.set(key, value);
      }
    }
    const query = params.toString();
    redirect(query ? `/reserve?${query}` : "/reserve");
  }

  redirect("/admin");
}


