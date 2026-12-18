import { useState } from "react";
import { useNavigate } from "react-router-dom";
import CreateProjectModal from "../components/CreateProjectModal";
import { FiPlus, FiSearch } from "react-icons/fi";

function Projects() {
    const [showModal, setShowModal] = useState(false);

    const [projects, setProjects] = useState([
        {
            id: 1,
            title: "He Deserve It",
            type: "Short Film",
            status: "In Progress",
            progress: 65,
            image:
                "https://images.unsplash.com/photo-1485095329183-d0797cdc5676?auto=format&fit=crop&w=900&q=80"
        },
        {
            id: 2,
            title: "Have a Good Day",
            type: "Short Film",
            status: "Completed",
            progress: 100,
            image:
                "https://images.unsplash.com/photo-1485095329183-d0797cdc5676?auto=format&fit=crop&w=900&q=80"
        },
    ]);
    return (
        <div className="max-w-[1600px] mx-auto">

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-7">

                <div>
                    <p className="text-sm text-[#8A8175] mb-1">
                        Workspace
                    </p>

                    <h1 className="text-2xl sm:text-3xl font-bold text-[#1F1F1F]">
                        Projects
                    </h1>

                    <p className="text-[#77716A] mt-2">
                        Manage all your creative projects in one place.
                    </p>
                </div>

                <button
                    onClick={() => setShowModal(true)}
                    className="flex items-center justify-center gap-2 bg-[#B87518] hover:bg-[#9E620F] text-white px-5 py-3 rounded-xl text-sm font-medium transition"
                >
                    <FiPlus size={18} />
                    Create Project
                </button>

            </div>


            {/* Search + Filter */}
            <div className="bg-white border border-[#E8E2D8] rounded-2xl p-4 mb-6">

                <div className="flex flex-col sm:flex-row gap-3">

                    <div className="relative flex-1">

                        <FiSearch size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8A8175]" />

                        <input type="text" placeholder="Search projects..." className="w-full bg-[#FAF9F6] border border-[#E8E2D8] rounded-xl py-3 pl-11 pr-4 outline-none text-sm focus:border-[#C88A32]" />

                    </div>

                    <select className="bg-[#FAF9F6] border border-[#E8E2D8] rounded-xl px-4 py-3 text-sm text-[#5F5A53] outline-none">
                        <option>All Projects</option>
                        <option>In Progress</option>
                        <option>Completed</option>
                        <option>Planning</option>
                    </select>

                </div>

            </div>


            {/* Project Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">

                {projects.map((project) => (
                    <ProjectCard
                        key={project.id}
                        id={project.id}
                        title={project.name || project.title}
                        type={project.type}
                        status={project.status}
                        progress={project.progress}
                        image={project.image}
                    />
                ))}

            </div>
            {showModal && (
                <CreateProjectModal
                    onClose={() => setShowModal(false)}
                    onCreate={(project) => {
                        setProjects((prevProjects) => [
                            ...prevProjects,
                            project,
                        ]);
                    }}
                />
            )}
        </div>
    );
}


function ProjectCard({ id, title, type, status, progress, image, }) {
    const navigate = useNavigate();

    return (
        <div className="bg-white border border-[#E8E2D8] rounded-2xl overflow-hidden hover:shadow-lg transition">

            <img src={image} alt={title} className="w-full h-48 object-cover" />

            <div className="p-5">

                <div className="flex items-start justify-between gap-3">

                    <div>
                        <p className="text-xs text-[#B87518] font-medium">
                            {type}
                        </p>

                        <h2 className="text-lg font-semibold text-[#1F1F1F] mt-1">
                            {title}
                        </h2>
                    </div>

                    <span className={`text-xs px-3 py-1.5 rounded-full whitespace-nowrap ${status === "Completed" ? "bg-[#E3F3E8] text-[#2E9B5B]" : status === "Planning" ? "bg-[#E4F0FB] text-[#3484C4]" : "bg-[#F5E8D0] text-[#A7650F]"}`}>
                        {status}
                    </span>

                </div>


                {/* Progress */}

                <div className="mt-5">

                    <div className="flex justify-between text-xs mb-2">

                        <span className="text-[#817A71]">
                            Progress
                        </span>

                        <span className="font-semibold">
                            {progress}%
                        </span>

                    </div>

                    <div className="h-2 bg-[#F0ECE5] rounded-full overflow-hidden">

                        <div className="h-full bg-[#C88A32] rounded-full transition-all" style={{ width: `${progress}%` }} />

                    </div>

                </div>


                <div className="flex items-center justify-between mt-5 pt-4 border-t border-[#EEE8DE]">

                    <span className="text-xs text-[#817A71]">
                        Last updated today
                    </span>

                    <button
                        onClick={() =>
                            navigate(`/projects/${id}`, {
                                state: {
                                    project: {
                                        id,
                                        name: title,
                                        type,
                                        status,
                                        progress,
                                        image,
                                    },
                                },
                            })
                        }
                        className="text-sm font-medium text-[#B87518] hover:text-[#8F570D]"
                    >
                        Open →
                    </button>

                </div>

            </div>

        </div>
    );
}

export default Projects;