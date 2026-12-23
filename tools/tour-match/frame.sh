#!/usr/bin/env bash
# Full-resolution (1920x1080) frames from the tour video:  bash frame.sh <m:ss[.s]> <out.jpg> [more m:ss out.jpg pairs...]
# Or a burst:  bash frame.sh --burst <m:ss> <seconds> <fps> <outDir>   (writes outDir/b001.jpg ...)
FF="C:/Users/sumit/AppData/Local/uv/cache/archive-v0/Wf21MXnDPv2NshGc/Lib/site-packages/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe"
VID="C:/Users/sumit/AppData/Local/Temp/claude/s/925657636221/scratchpad/video/tour.mp4"
if [ "$1" = "--burst" ]; then
  mkdir -p "$5"
  "$FF" -hide_banner -loglevel error -ss "$2" -i "$VID" -t "$3" -vf "fps=$4" -q:v 2 "$5/b%03d.jpg"
  ls "$5" | wc -l
  exit
fi
while [ $# -ge 2 ]; do
  "$FF" -hide_banner -loglevel error -y -ss "$1" -i "$VID" -frames:v 1 -q:v 2 "$2" && echo "$2"
  shift 2
done
