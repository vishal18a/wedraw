
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconProp } from "@fortawesome/fontawesome-svg-core";

interface IconProps {
  regularIcon: IconProp;
  active: boolean;
  onClick: () => void;
}

export default function regularIcon ({ regularIcon, active, onClick }: IconProps) {
  return(
     <p
      onClick={onClick}
      className={`h-10 w-10 rounded-full border border-gray-300 cursor-pointer flex items-center justify-center
      ${active ? "bg-radial from-gray-400 to-white text-black" : "bg-gray-white border-gray-300 text-black"}`}
    >
      <FontAwesomeIcon icon={regularIcon} />
    </p>

)}