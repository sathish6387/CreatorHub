import { useState } from "react";
import { FiX } from "react-icons/fi";
import ProjectImage from "./ProjectImage";

function CreateProjectModal({ onClose, onCreate, initialType = "Short Film" }) {
  const [formData, setFormData] = useState({
    name: "",
    type: initialType,
    description: "",
  });

  const [error, setError] = useState("");
  const [processing, setProcessing] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const [busy, setBusy] = useState(false);
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.name.trim()) {
      setError("Project name is required.");
      return;
    }

    const newProject = {
      id: Date.now(),
      ...formData,
      status: "Planning",
    };

    if (busy || processing) return;
    setBusy(true);
    try {
      await onCreate(newProject);
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Overlay */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/30 backdrop-blur-sm"
      />

      {/* Modal */}
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-[#E8E2D8]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#E8E2D8]">
          <div>
            <h2 className="text-xl font-bold text-[#1F1F1F]">
              Create New Project
            </h2>

            <p className="text-sm text-[#817A71] mt-1">
              Start planning your next creative project.
            </p>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#77716A] hover:bg-[#F8F6F1] transition"
          >
            <FiX size={20} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Project Name */}
          <div>
            <label className="block text-sm font-medium text-[#3F3A34] mb-2">
              Project Name <span className="text-red-500">*</span>
            </label>

            <input
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              placeholder="Eg: He Deserve It"
              className="w-full bg-[#FAF9F6] border border-[#E8E2D8] rounded-xl px-4 py-3 text-sm outline-none focus:border-[#C88A32] focus:ring-2 focus:ring-[#C88A32]/10"
            />
          </div>

          {/* Project Type */}
          <div>
            <label className="block text-sm font-medium text-[#3F3A34] mb-2">
              Project Type
            </label>

            <select
              name="type"
              value={formData.type}
              onChange={handleChange}
              className="w-full bg-[#FAF9F6] border border-[#E8E2D8] rounded-xl px-4 py-3 text-sm outline-none focus:border-[#C88A32]"
            >
              <option>Short Film</option>
              <option>Feature Film</option>
              <option>Web Series</option>
              <option>Music Video</option>
              <option>Documentary</option>
              <option>Advertisement</option>
              <option>Other</option>
            </select>
          </div>

          <ProjectImage
            image={formData.image}
            disabled={busy}
            onBusy={setProcessing}
            onChange={(image) => setFormData((prev) => ({ ...prev, image }))}
          />
          {/* Description */}
          <div>
            <label className="block text-sm font-medium text-[#3F3A34] mb-2">
              Description
            </label>

            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows="4"
              placeholder="Tell us about your project..."
              className="w-full bg-[#FAF9F6] border border-[#E8E2D8] rounded-xl px-4 py-3 text-sm outline-none resize-none focus:border-[#C88A32] focus:ring-2 focus:ring-[#C88A32]/10"
            />
          </div>

          {/* Error */}
          {error && (
            <div className="bg-red-50 border border-red-100 text-red-600 text-sm px-4 py-3 rounded-xl">
              {error}
            </div>
          )}

          {/* Buttons */}
          <div className="flex justify-end gap-3 pt-3 border-t border-[#E8E2D8]">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl border border-[#E8E2D8] text-sm font-medium text-[#5F5A53] hover:bg-[#F8F6F1] transition"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={busy || processing}
              className="px-5 py-2.5 rounded-xl bg-[#B87518] hover:bg-[#9E620F] text-white text-sm font-medium transition"
            >
              Create Project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default CreateProjectModal;
