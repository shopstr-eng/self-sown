export default function MapLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-black">
      <li className="flex items-center gap-2">
        <span className="bg-primary-yellow inline-block h-4 w-3 rounded-t-full border-2 border-black" />
        Self-sown seller
      </li>
      <li className="flex items-center gap-2">
        <span className="inline-block h-3.5 w-2.5 rounded-t-full border-2 border-black bg-white" />
        Directory listing
      </li>
      <li className="flex items-center gap-2">
        <span className="inline-block h-3 w-3 rounded-full border-2 border-black bg-white" />
        Off-farm location
      </li>
    </ul>
  );
}
