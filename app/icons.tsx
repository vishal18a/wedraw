import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconProp } from "@fortawesome/fontawesome-svg-core";

interface IconProps {
  fontName: IconProp;
  active: boolean;
  onClick: () => void;
}




export default function Icons({ fontName, active, onClick }: IconProps) {

  return (
    <p
      onClick={onClick}
      className={`h-10 w-10 rounded-full border cursor-pointer flex items-center justify-center
      ${active ? "bg-radial from-gray-400 to-white border-gray-400 text-white" : "bg-gray-white border-gray-300 text-black"}`}
    >
      <FontAwesomeIcon icon={fontName} />
    </p>
  );
}