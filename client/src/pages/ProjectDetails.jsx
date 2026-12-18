import { useState } from "react";
import { FiArrowLeft, FiFilm, FiUsers, FiMapPin, FiCalendar, FiDollarSign, FiFolder, FiCheckSquare, } from "react-icons/fi";
import { useNavigate, useParams, useLocation } from "react-router-dom";

const tabs = [
    {
        name: "Overview",
        icon: FiFilm,
    },
    {
        name: "Scenes",
        icon: FiFilm,
    },
    {
        name: "Cast",
        icon: FiUsers,
    },
    {
        name: "Crew",
        icon: FiUsers,
    },
    {
        name: "Locations",
        icon: FiMapPin,
    },
    {
        name: "Schedule",
        icon: FiCalendar,
    },
    {
        name: "Budget",
        icon: FiDollarSign,
    },
    {
        name: "Assets",
        icon: FiFolder,
    },
];

function ProjectDetails() {
    const navigate = useNavigate();
    const { id } = useParams();
    const location = useLocation();

    const project = location.state?.project;

    const [activeTab, setActiveTab] = useState("Overview");

    // Temporary project data
    if (!project) {
        return (
            <div className="p-8">
                <h1 className="text-xl font-bold">
                    Project not found
                </h1>

                <button
                    onClick={() => navigate("/projects")}
                    className="mt-4 text-[#B87518]"
                >
                    ← Back to Projects
                </button>
            </div>
        );
    }

    return (
        <div className="max-w-[1600px] mx-auto">

            {/* Back */}
            <button
                onClick={() => navigate("/projects")}
                className="flex items-center gap-2 text-sm text-[#77716A] hover:text-[#B87518] transition mb-5"
            >
                <FiArrowLeft size={17} />
                Back to Projects
            </button>


            {/* Project Header */}
            <section className="bg-white border border-[#E8E2D8] rounded-2xl overflow-hidden">

                <div className="p-6 sm:p-8">

                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">

                        <div>

                            <div className="flex items-center gap-3 mb-3">

                                <span className="px-3 py-1 rounded-full bg-[#F5E8D0] text-[#A7650F] text-xs font-medium">
                                    {project.type}
                                </span>

                                <span className="px-3 py-1 rounded-full bg-[#FFF4DD] text-[#A7650F] text-xs font-medium">
                                    {project.status}
                                </span>

                            </div>

                            <h1 className="text-2xl sm:text-3xl font-bold text-[#1F1F1F]">
                                {project.name}
                            </h1>

                            <p className="text-[#77716A] mt-2 max-w-2xl">
                                {project.description}
                            </p>

                        </div>


                        {/* Progress */}
                        <div className="w-full lg:w-64">

                            <div className="flex justify-between mb-2">

                                <span className="text-sm text-[#817A71]">
                                    Project Progress
                                </span>

                                <span className="text-sm font-semibold">
                                    {project.progress}%
                                </span>

                            </div>

                            <div className="h-2.5 bg-[#F0ECE5] rounded-full overflow-hidden">

                                <div
                                    className="h-full bg-[#C88A32] rounded-full"
                                    style={{
                                        width: `${project.progress}%`,
                                    }}
                                />

                            </div>

                        </div>

                    </div>

                </div>


                {/* Tabs */}
                <div className="border-t border-[#E8E2D8] px-4 sm:px-6 overflow-x-auto">

                    <div className="flex min-w-max">

                        {tabs.map((tab) => {

                            const Icon = tab.icon;

                            const active = activeTab === tab.name;

                            return (
                                <button
                                    key={tab.name}
                                    onClick={() => {
                                        if (tab.name === "Scenes") {
                                            navigate(`/projects/${id}/scenes`, { state: { project } });
                                            return;
                                        }
                                        setActiveTab(tab.name);
                                    }}
                                    className={`flex items-center gap-2 px-4 py-4 text-sm font-medium border-b-2 transition ${active
                                        ? "text-[#B87518] border-[#B87518]"
                                        : "text-[#77716A] border-transparent hover:text-[#1F1F1F]"
                                        }`}
                                >
                                    <Icon size={16} />
                                    {tab.name}
                                </button>
                            );
                        })}

                    </div>

                </div>

            </section>


            {/* Tab Content */}
            <section className="mt-6">

                {activeTab === "Overview" && (
                    <Overview project={project} />
                )}

                {activeTab !== "Overview" && (
                    <ComingSoon title={activeTab} />
                )}

            </section>

        </div>
    );
}


/* Overview */

function Overview({ project }) {
    const navigate = useNavigate();

    const stats = [
        {
            label: "Scenes",
            value: "24",
            icon: FiFilm,
        },
        {
            label: "Cast",
            value: "8",
            icon: FiUsers,
        },
        {
            label: "Locations",
            value: "6",
            icon: FiMapPin,
        },
        {
            label: "Tasks",
            value: "32",
            icon: FiCheckSquare,
        },
    ];

    return (
        <div className="space-y-5">

            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">

                {stats.map((stat) => {

                    const Icon = stat.icon;

                    return (
                        <div
                            key={stat.label}
                            className="bg-white border border-[#E8E2D8] rounded-2xl p-5"
                        >

                            <div className="w-10 h-10 rounded-xl bg-[#F5E8D0] text-[#B87518] flex items-center justify-center">
                                <Icon size={19} />
                            </div>

                            <p className="text-sm text-[#817A71] mt-4">
                                {stat.label}
                            </p>

                            <p className="text-2xl font-bold mt-1">
                                {stat.value}
                            </p>

                        </div>
                    );
                })}

            </div>


            {/* Project Information */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

                <div className="bg-white border border-[#E8E2D8] rounded-2xl p-6">

                    <h2 className="text-lg font-semibold">
                        Project Information
                    </h2>

                    <div className="mt-5 space-y-4">

                        <InfoRow
                            label="Project Type"
                            value={project.type}
                        />

                        <InfoRow
                            label="Start Date"
                            value={project.startDate}
                        />

                        <InfoRow
                            label="Target Date"
                            value={project.targetDate}
                        />

                        <InfoRow
                            label="Status"
                            value={project.status}
                        />

                    </div>

                </div>


                {/* Quick Actions */}
                <div className="bg-white border border-[#E8E2D8] rounded-2xl p-6">

                    <h2 className="text-lg font-semibold">
                        Quick Actions
                    </h2>

                    <div className="grid grid-cols-2 gap-3 mt-5">

                        {/* Write Script */}
                        <button
                            onClick={() =>
                                navigate(`/projects/${project.id}/script`, {
                                    state: {
                                        project: project,
                                    },
                                })
                            }
                            className="flex items-center gap-3 p-4 rounded-xl bg-[#FAF9F6] border border-[#E8E2D8] hover:border-[#C88A32] hover:bg-[#FFF9EF] transition text-left"
                        >
                            <div className="w-9 h-9 rounded-lg bg-[#F5E8D0] text-[#B87518] flex items-center justify-center">
                                <FiFilm size={17} />
                            </div>

                            <span className="text-sm font-medium">
                                Write Script
                            </span>
                        </button>

                        <button
                            onClick={() => navigate(`/projects/${project.id}/scenes`, { state: { project } })}
                            className="flex items-center gap-3 p-4 rounded-xl bg-[#FAF9F6] border border-[#E8E2D8] hover:border-[#C88A32] hover:bg-[#FFF9EF] transition text-left"
                        >
                            <div className="w-9 h-9 rounded-lg bg-[#F5E8D0] text-[#B87518] flex items-center justify-center">
                                <FiFilm size={17} />
                            </div>
                            <span className="text-sm font-medium">Manage Scenes</span>
                        </button>


                        {/* Add Cast */}
                        <QuickAction
                            icon={FiUsers}
                            title="Add Cast"
                        />


                        {/* Schedule Shoot */}
                        <QuickAction
                            icon={FiCalendar}
                            title="Schedule Shoot"
                        />


                        {/* Upload Asset */}
                        <QuickAction
                            icon={FiFolder}
                            title="Upload Asset"
                        />

                    </div>

                </div>

            </div>

        </div>
    );
}


function InfoRow({ label, value }) {

    return (
        <div className="flex items-center justify-between py-3 border-b border-[#F0ECE5] last:border-0">

            <span className="text-sm text-[#817A71]">
                {label}
            </span>

            <span className="text-sm font-medium text-[#3F3A34]">
                {value}
            </span>

        </div>
    );
}


function QuickAction({ icon: Icon, title }) {

    return (
        <button className="flex items-center gap-3 p-4 rounded-xl bg-[#FAF9F6] border border-[#E8E2D8] hover:border-[#C88A32] hover:bg-[#FFF9EF] transition text-left">

            <div className="w-9 h-9 rounded-lg bg-[#F5E8D0] text-[#B87518] flex items-center justify-center">
                <Icon size={17} />
            </div>

            <span className="text-sm font-medium">
                {title}
            </span>

        </button>
    );
}


function ComingSoon({ title }) {

    return (
        <div className="bg-white border border-[#E8E2D8] rounded-2xl p-10 text-center">

            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F5E8D0] text-[#B87518] flex items-center justify-center">
                <FiFolder size={25} />
            </div>

            <h2 className="text-xl font-semibold mt-4">
                {title}
            </h2>

            <p className="text-sm text-[#817A71] mt-2">
                This workspace will be built in the next phase.
            </p>

        </div>
    );
}

export default ProjectDetails;
