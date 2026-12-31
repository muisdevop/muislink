#pragma once
struct Preset {int width,height; unsigned long quality;};
inline constexpr Preset speed{1024,640,55},balanced{1600,1000,73},detail{2560,1600,88};
// Aim at pixel centres. Reject desktops wider than the absolute input range.
inline int absoluteAxis(int n,int origin,int size,int base,int span){
    const auto offset=static_cast<long long>(origin)-base;
    if(n<0||n>65535||size<1||span<1||span>65536||offset<0||offset+size>span)return -1;
    const auto pixel=offset+(n*(size-1LL)+32767)/65535;
    return static_cast<int>((pixel*65536+32768)/span);
}
