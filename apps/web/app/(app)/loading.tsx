import { Loading } from "@/components/ui/States";

export default function AppLoading() {
  return (
    <div className="flex flex-col gap-4">
      <div className="skeleton h-7 w-48" />
      <Loading rows={6} />
    </div>
  );
}
