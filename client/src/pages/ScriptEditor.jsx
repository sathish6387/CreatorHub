import { useState, useRef } from "react";
import {
    FiArrowLeft,
    FiPlus,
    FiTrash2,
    FiSave,
    FiMoreVertical,
} from "react-icons/fi";
import { useLocation, useNavigate, useParams } from "react-router-dom";

function ScriptEditor() {
    const navigate = useNavigate();
    const { id } = useParams();
    const location = useLocation();

    const project = location.state?.project;

    const textareaRefs = useRef({});

    const [scenes, setScenes] = useState([
        {
            id: 1,
            title: "Scene 1",
            heading: "INT. HOUSE - NIGHT",

            blocks: [
                {
                    id: 1,
                    type: "action",
                    content:
                        "Sathish enters the room slowly. He looks around the empty room.",
                },
                {
                    id: 2,
                    type: "character",
                    content: "SATHISH",
                },
                {
                    id: 3,
                    type: "dialogue",
                    content: "Is anyone here?",
                },
            ],
        },

        {
            id: 2,
            title: "Scene 2",
            heading: "EXT. STREET - NIGHT",

            blocks: [
                {
                    id: 1,
                    type: "action",
                    content:
                        "Sathish walks alone through the empty street.",
                },
            ],
        },
    ]);

    const screenplayTypes = [
        { value: "action", label: "Action" },
        { value: "character", label: "Character" },
        { value: "dialogue", label: "Dialogue" },
        { value: "parenthetical", label: "Parenthetical" },
        { value: "transition", label: "Transition" },
    ];

    const addBlock = (type = "action") => {
        setScenes((prevScenes) =>
            prevScenes.map((scene) => {
                if (scene.id === activeSceneId) {
                    return {
                        ...scene,

                        blocks: [
                            ...scene.blocks,
                            {
                                id: Date.now(),
                                type,
                                content: "",
                            },
                        ],
                    };
                }

                return scene;
            })
        );
    };

    const updateBlock = (blockId, value) => {
        setScenes((prevScenes) =>
            prevScenes.map((scene) => {
                if (scene.id === activeSceneId) {
                    return {
                        ...scene,

                        blocks: scene.blocks.map((block) =>
                            block.id === blockId
                                ? {
                                    ...block,
                                    content: value,
                                }
                                : block
                        ),
                    };
                }

                return scene;
            })
        );
    };

    const deleteBlock = (blockId) => {
        setScenes((prevScenes) =>
            prevScenes.map((scene) => {
                if (scene.id === activeSceneId) {
                    return {
                        ...scene,
                        blocks: scene.blocks.filter(
                            (block) => block.id !== blockId
                        ),
                    };
                }

                return scene;
            })
        );
    };

    const [activeSceneId, setActiveSceneId] = useState(1);

    const activeScene = scenes.find(
        (scene) => scene.id === activeSceneId
    );
    const addScene = () => {
        const newScene = {
            id: Date.now(),
            title: `Scene ${scenes.length + 1}`,
            heading: "",
            content: "",
        };

        setScenes((prev) => [...prev, newScene]);
        setActiveSceneId(newScene.id);
    };

    const deleteScene = () => {
        if (scenes.length === 1) return;

        const updatedScenes = scenes.filter(
            (scene) => scene.id !== activeSceneId
        );

        setScenes(updatedScenes);
        setActiveSceneId(updatedScenes[0].id);
    };

    const wordCount = activeScene?.content
        ? activeScene.content.trim().split(/\s+/).length
        : 0;

    return (
        <div className="fixed inset-0 bg-[#F8F6F1] flex flex-col">

            {/* Top Bar */}
            <header className="h-16 bg-white border-b border-[#E8E2D8] flex items-center justify-between px-4 sm:px-6 shrink-0">

                <div className="flex items-center gap-4">

                    <button
                        onClick={() =>
                            navigate(`/projects/${id}`, {
                                state: {
                                    project: project,
                                },
                            })
                        }
                        className="w-9 h-9 rounded-lg hover:bg-[#F8F6F1] flex items-center justify-center text-[#6B6B6B]"
                    >
                        <FiArrowLeft size={19} />
                    </button>

                    <div>
                        <h1>{project?.name || "Script Editor"}</h1>

                        <p className="text-xs text-[#8A8175]">
                            Screenplay
                        </p>
                    </div>

                </div>


                <div className="flex items-center gap-2">

                    <span className="hidden sm:block text-xs text-[#8A8175] mr-2">
                        {wordCount} words
                    </span>

                    <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#B87518] text-white text-sm hover:bg-[#9E620F] transition">
                        <FiSave size={16} />
                        Save
                    </button>

                    <button className="w-9 h-9 rounded-lg hover:bg-[#F8F6F1] flex items-center justify-center text-[#6B6B6B]">
                        <FiMoreVertical size={18} />
                    </button>

                </div>

            </header>


            {/* Main */}
            <div className="flex flex-1 min-h-0">


                {/* Scene Sidebar */}
                <aside className="w-64 bg-white border-r border-[#E8E2D8] flex flex-col shrink-0">

                    <div className="p-4 border-b border-[#E8E2D8] flex items-center justify-between">

                        <div>
                            <h2 className="font-semibold text-sm">
                                Scenes
                            </h2>

                            <p className="text-xs text-[#8A8175] mt-1">
                                {scenes.length} scenes
                            </p>
                        </div>

                        <button
                            onClick={addScene}
                            className="w-8 h-8 rounded-lg bg-[#F5E8D0] text-[#B87518] flex items-center justify-center hover:bg-[#EEDDBE]"
                        >
                            <FiPlus size={17} />
                        </button>

                    </div>


                    <div className="flex-1 overflow-y-auto p-3 space-y-2">

                        {scenes.map((scene, index) => {

                            const active =
                                scene.id === activeSceneId;

                            return (
                                <button
                                    key={scene.id}
                                    onClick={() =>
                                        setActiveSceneId(scene.id)
                                    }
                                    className={`w-full text-left p-3 rounded-xl border transition ${active
                                        ? "bg-[#FFF7E9] border-[#D9A85D]"
                                        : "bg-white border-transparent hover:bg-[#FAF9F6]"
                                        }`}
                                >

                                    <div className="flex items-center justify-between">

                                        <span
                                            className={`text-sm font-medium ${active
                                                ? "text-[#A7650F]"
                                                : "text-[#4E4943]"
                                                }`}
                                        >
                                            {scene.title}
                                        </span>

                                        <span className="text-[10px] text-[#A09A92]">
                                            {index + 1}
                                        </span>

                                    </div>

                                    <p className="text-xs text-[#8A8175] mt-1 truncate">
                                        {scene.heading || "Empty scene"}
                                    </p>

                                </button>
                            );
                        })}

                    </div>


                    {/* Delete */}
                    <div className="p-3 border-t border-[#E8E2D8]">

                        <button
                            onClick={deleteScene}
                            disabled={scenes.length === 1}
                            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm text-red-500 hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                            <FiTrash2 size={16} />
                            Delete Scene
                        </button>

                    </div>

                </aside>


                {/* Editor */}
                <main className="flex-1 overflow-y-auto bg-[#F1EEE8]">

                    {/* ================= SCRIPT TOOLBAR ================= */}

                    <div className="w-full max-w-[850px] mx-auto mt-6 sticky top-0 z-10 px-2 ">

                        <div className="bg-white border border-[#E8E2D8] rounded-xl px-5 py-4">

                            <p className="text-xs text-[#77716A] mb-3">
                                Add screenplay element
                            </p>

                            <div className="flex flex-wrap gap-2">

                                {screenplayTypes.map((type) => (

                                    <button
                                        key={type.value}
                                        onClick={() =>
                                            addBlock(type.value)
                                        }
                                        className="px-3 py-2 rounded-lg border border-[#E8E2D8] bg-[#FAF9F6] text-xs font-medium hover:border-[#B87518] hover:text-[#B87518] hover:bg-[#FFF9EF] transition "
                                    >
                                        + {type.label}
                                    </button>

                                ))}

                            </div>

                        </div>

                    </div>

                    <div className="py-5">

                        {/* ================= SCREENPLAY SHEET ================= */}
                        <div className="w-full max-w-[850px] min-h-[1100px] mx-auto bg-white border border-[#E5E0D8] shadow-[0_4px_25px_rgba(0,0,0,0.08)] px-20 py-16 ">

                            {/* Scene Heading */}
                            {activeScene && (
                                <input
                                    value={activeScene.heading}
                                    onChange={(e) => {
                                        setScenes((prevScenes) =>
                                            prevScenes.map((scene) =>
                                                scene.id === activeSceneId
                                                    ? {
                                                        ...scene,
                                                        heading: e.target.value,
                                                    }
                                                    : scene
                                            )
                                        );
                                    }}
                                    className=" w-full bg-transparent outline-none uppercase font-semibold text-[#1F1F1F] text-lg tracking-wide mb-10 "
                                    placeholder="INT. LOCATION - TIME"
                                />
                            )}

                            {/* ================= SCRIPT BLOCKS ================= */}

                            <div className="space-y-7">

                                {activeScene?.blocks?.map((block) => (

                                    <div
                                        key={block.id}
                                        className="group relative"
                                    >

                                        {/* Element Type */}
                                        <div className="flex justify-center mb-2">

                                            <select
                                                value={block.type}
                                                onChange={(e) => {

                                                    const newType = e.target.value;

                                                    setScenes((prevScenes) =>
                                                        prevScenes.map((scene) =>
                                                            scene.id === activeSceneId
                                                                ? {
                                                                    ...scene,

                                                                    blocks: scene.blocks.map(
                                                                        (item) =>
                                                                            item.id === block.id
                                                                                ? {
                                                                                    ...item,
                                                                                    type: newType,
                                                                                }
                                                                                : item
                                                                    ),
                                                                }
                                                                : scene
                                                        )
                                                    );
                                                }}
                                                className="text-xs border border-[#E8E2D8] rounded-lg px-3 py-1.5 text-[#77716A] bg-[#FAF9F6] outline-none focus:border-[#B87518] "
                                            >

                                                {screenplayTypes.map((type) => (

                                                    <option
                                                        key={type.value}
                                                        value={type.value}
                                                    >
                                                        {type.label}
                                                    </option>

                                                ))}

                                            </select>

                                        </div>


                                        {/* ================= CONTENT ================= */}

                                        <textarea
                                            ref={(el) => {
                                                textareaRefs.current[block.id] = el;
                                            }}
                                            value={block.content}
                                            onChange={(e) =>
                                                updateBlock(block.id, e.target.value)
                                            }
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter" && !e.shiftKey) {
                                                    e.preventDefault();

                                                    let nextType = "action";

                                                    if (block.type === "character") {
                                                        nextType = "dialogue";
                                                    } else if (block.type === "dialogue") {
                                                        nextType = "action";
                                                    } else if (block.type === "parenthetical") {
                                                        nextType = "dialogue";
                                                    } else if (block.type === "transition") {
                                                        nextType = "action";
                                                    }

                                                    const newBlockId = Date.now();

                                                    const newBlock = {
                                                        id: newBlockId,
                                                        type: nextType,
                                                        content: "",
                                                    };

                                                    setScenes((prevScenes) =>
                                                        prevScenes.map((scene) =>
                                                            scene.id === activeSceneId
                                                                ? {
                                                                    ...scene,
                                                                    blocks: [
                                                                        ...scene.blocks,
                                                                        newBlock,
                                                                    ],
                                                                }
                                                                : scene
                                                        )
                                                    );
                                                    setTimeout(() => {
                                                        textareaRefs.current[newBlockId]?.focus();
                                                    }, 0);
                                                }
                                            }}
                                            placeholder={`Enter ${block.type}...`}
                                            rows={2}
                                            className={`resize-none outline-none bg-transparent text-[#1F1F1F] leading-7 w-full min-h-[55px] ${block.type === "action"
                                                ? "text-left"
                                                : ""
                                                } 
                                                ${block.type === "character"
                                                    ? "text-center uppercase font-semibold max-w-[420px] mx-auto"
                                                    : ""
                                                }
                                                ${block.type === "dialogue"
                                                    ? "text-left max-w-[500px] mx-auto"
                                                    : ""
                                                }
                                                ${block.type === "parenthetical"
                                                    ? "text-center max-w-[400px] mx-auto italic"
                                                    : ""
                                                }
                                                ${block.type === "transition"
                                                    ? "text-right uppercase font-semibold"
                                                    : ""
                                                }`}
                                        />


                                        {/* Delete Button */}

                                        <button
                                            onClick={() =>
                                                deleteBlock(block.id)
                                            }
                                            className="absolute right-0 top-0 opacity-0 group-hover:opacity-100 text-xs text-red-500 transition "
                                        >
                                            Delete
                                        </button>

                                    </div>

                                ))}

                            </div>

                        </div>

                    </div>

                </main>

            </div>

        </div>
    );
}

export default ScriptEditor;  
