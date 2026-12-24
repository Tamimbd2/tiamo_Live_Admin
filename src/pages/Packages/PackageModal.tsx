import { useState, useEffect, FormEvent } from "react";
import { X, Loader2, Film, ImageIcon, Frame } from "lucide-react";
import { Gift } from "./types";
import { SVGAPreview } from "../../components/SVGAPreview";

interface PackageModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: Partial<Gift>, file: File | null, frameFile?: File | null) => void;
  initialData?: Gift | null;
  isUploading: boolean;
  categoryName: string;
}

export const PackageModal = ({ isOpen, onClose, onSubmit, initialData, isUploading, categoryName }: PackageModalProps) => {
  const [formData, setFormData] = useState<Partial<Gift>>({
    name: "",
    price: "",
    tier: "premium",
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [frameFile, setFrameFile] = useState<File | null>(null);
  const [framePreview, setFramePreview] = useState<string>("");

  useEffect(() => {
    if (initialData) {
      setFormData({ ...initialData, tier: "premium" });
      setPreviewUrl(initialData.imageURL || (initialData as any).imageUrl || "");
      setFramePreview(initialData.frameUrl || "");
    } else {
      setFormData({ name: "", price: "", tier: "premium", frameUrl: "" });
      setPreviewUrl("");
      setFramePreview("");
    }
    setSelectedFile(null);
    setFrameFile(null);
  }, [initialData, isOpen]);

  const handleFileChange = (file: File | null) => {
    setSelectedFile(file);
    if (file) {
      const lower = file.name.toLowerCase();
      if (file.type.startsWith("image/") || lower.endsWith(".svga")) {
        setPreviewUrl(URL.createObjectURL(file));
      } else {
        setPreviewUrl("");
      }
    } else {
      setPreviewUrl(initialData?.imageURL || (initialData as any)?.imageUrl || "");
    }
  };

  if (!isOpen) return null;

  const isSVGA = selectedFile
    ? selectedFile.name.toLowerCase().endsWith(".svga")
    : Boolean(previewUrl && previewUrl.toLowerCase().includes(".svga"));

  const frameIsSvga = (frameFile?.name || framePreview).toLowerCase().includes(".svga");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md lg:pl-64 dark:bg-black/80 bg-black/20">
      <div className="dark:bg-gray-900 bg-white w-full max-w-md rounded-[2.5rem] p-8 shadow-2xl relative border md:border-gray-100 dark:border-gray-800">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-black dark:text-white">{initialData ? `Edit ${categoryName}` : `New ${categoryName}`}</h2>
          <button type="button" onClick={onClose} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full dark:text-white transition-colors hover:text-red-500">
            <X size={20} />
          </button>
        </div>

        <form className="space-y-4 max-h-[75vh] overflow-y-auto pr-1" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(formData, selectedFile, frameFile); }}>
          <div className="space-y-1">
            <label className="text-[10px] font-black text-gray-400 ml-1 uppercase tracking-wider">
              Package Name
            </label>
            <input
              type="text"
              placeholder="e.g. Tiamo King 1 (empty = file name)"
              className="w-full p-4 rounded-2xl outline-none border transition-all bg-gray-50 dark:bg-gray-800 dark:text-white border focus:border-blue-500 cursor-text"
              value={formData.name || ""}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-black text-gray-400 ml-1 uppercase tracking-wider">
              Coin Price
            </label>
            <input
              type="number"
              placeholder="e.g. 1000"
              required
              className="w-full p-4 rounded-2xl outline-none font-mono border transition-all bg-gray-50 dark:bg-gray-800 dark:text-white border focus:border-blue-500 cursor-text"
              value={formData.price || ""}
              onChange={(e) => setFormData({ ...formData, price: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-black text-gray-400 ml-1 uppercase tracking-wider">
              Upload Any File (Image, SVGA, GIF, etc.)
            </label>
            <label className="flex flex-col items-center justify-center w-full min-h-36 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-2xl cursor-pointer hover:bg-blue-50/50 dark:hover:bg-blue-900/10 transition-all group overflow-hidden p-3 relative">
              {previewUrl && !isSVGA ? (
                <div className="flex flex-col items-center justify-center gap-2">
                  <img src={previewUrl} alt="Preview" className="h-24 max-w-full object-contain rounded-xl shadow-sm" />
                  <span className="text-[11px] text-blue-500 font-bold">
                    {selectedFile ? selectedFile.name : "Change File"}
                  </span>
                </div>
              ) : isSVGA && previewUrl ? (
                <div className="flex flex-col items-center justify-center gap-2">
                  <div className="w-24 h-24 flex items-center justify-center">
                    <SVGAPreview url={previewUrl} />
                  </div>
                  <span className="text-[11px] text-blue-500 font-bold">
                    {selectedFile ? selectedFile.name : "Change SVGA"}
                  </span>
                </div>
              ) : selectedFile ? (
                <div className="flex flex-col items-center justify-center gap-2 text-center">
                  <Film className="text-blue-500" size={32} />
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-200 line-clamp-1">
                    {selectedFile.name}
                  </span>
                  <span className="text-[10px] text-gray-400">Click to replace file</span>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center text-center">
                  <div className="flex items-center gap-2 text-gray-400 group-hover:text-blue-500 transition-colors mb-1">
                    <ImageIcon size={26} />
                    <Film size={26} />
                  </div>
                  <span className="text-xs text-gray-500 dark:text-gray-400 mt-1 font-bold">
                    Select Any File
                  </span>
                  <span className="text-[10px] text-gray-400 mt-0.5">
                    Images, SVGA, GIF, or any other file
                  </span>
                </div>
              )}
              <input
                type="file"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-black text-gray-400 ml-1 uppercase tracking-wider flex items-center gap-1">
              <Frame size={12} /> Optional Viewer Frame (PNG / WebP / GIF / SVGA)
            </label>
            <div className="flex items-center gap-3 p-3 rounded-2xl border border-dashed border-amber-300/60 dark:border-amber-700/50 bg-amber-50/40 dark:bg-amber-900/10">
              <label className="relative w-20 h-20 shrink-0 rounded-xl bg-gray-900 flex items-center justify-center cursor-pointer overflow-hidden">
                {framePreview ? (
                  <>
                    <div className="absolute w-9 h-9 rounded-full bg-teal-600 mt-3" />
                    {frameIsSvga ? (
                      <div className="relative w-full h-full"><SVGAPreview url={framePreview} /></div>
                    ) : (
                      <img src={framePreview} alt="Frame" className="relative w-full h-full object-contain" />
                    )}
                  </>
                ) : (
                  <Frame className="text-amber-400" size={26} />
                )}
                <input
                  type="file"
                  accept="image/png,image/webp,image/gif,.svga"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setFrameFile(f);
                    setFramePreview(f ? URL.createObjectURL(f) : formData.frameUrl || "");
                  }}
                />
              </label>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-gray-700 dark:text-gray-200 truncate">
                  {frameFile ? frameFile.name : framePreview ? "Frame attached (click picture to change)" : "No frame (click the box to add)"}
                </p>
                <p className="text-[10px] text-gray-400 mt-0.5 leading-snug">
                  Users with this package get it free around their picture in the live room viewer line. Square image with a round hole in the middle, like the VIP frame (500x500).
                </p>
                {framePreview && (
                  <button
                    type="button"
                    onClick={() => {
                      setFrameFile(null);
                      setFramePreview("");
                      setFormData({ ...formData, frameUrl: "" });
                    }}
                    className="mt-1.5 px-3 py-1 rounded-lg bg-red-50 text-red-500 hover:bg-red-100 text-[11px] font-bold"
                  >
                    Remove frame
                  </button>
                )}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isUploading}
            className="w-full dark:bg-blue-200 h-14 rounded-2xl font-semibold shadow shadow-blue-500/25 bg-gray-200 text-black disabled:bg-gray-400 transition-all mt-4 hover:bg-gray-100 flex items-center justify-center"
          >
            {isUploading ? <Loader2 className="animate-spin" size={24} /> : initialData ? "Update Database" : "Deploy Asset"}
          </button>
        </form>
      </div>
    </div>
  );
};
