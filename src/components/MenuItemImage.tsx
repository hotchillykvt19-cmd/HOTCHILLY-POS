import { useState } from 'react';
import { Flame, UtensilsCrossed } from 'lucide-react';

interface MenuItemImageProps {
  src?: string;
  alt: string;
  category: string;
  className?: string;
}

export function MenuItemImage({ src, alt, category, className = 'h-24 w-full' }: MenuItemImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const tone =
      category.includes('Drink')
        ? 'bg-[#EEF5EE] text-[#2F855A]'
        : category.includes('Dessert')
          ? 'bg-[#FDF4EC] text-[#B45309]'
          : category.includes('Combo')
            ? 'bg-[#FDF2F2] text-[#C81D25]'
            : 'bg-[#F3F4F6] text-[#4B5563]';

    return (
      <div className={`${className} ${tone} flex flex-col items-center justify-center gap-1 select-none`}>
        {category.includes('Combo') ? (
          <Flame className="w-6 h-6 opacity-80" strokeWidth={1.75} />
        ) : (
          <UtensilsCrossed className="w-5 h-5 opacity-70" strokeWidth={1.75} />
        )}
        <span className="text-[11px] font-medium px-2 text-center truncate max-w-full opacity-80">
          {category}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover`}
    />
  );
}
