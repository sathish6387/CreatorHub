import { FiSearch, FiBell, FiChevronDown, } from "react-icons/fi";

function Navbar() {
    return (
        <header className="h-20 bg-white border-b border-[#E8E2D8] flex items-center justify-between px-4 sm:px-6 lg:px-8">

            {/* Search */}
            <div className="relative w-full max-w-xl">

                <FiSearch size={19} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8A8175]" />

                <input type="text" placeholder="Search projects, scenes, tasks, people..." className="w-full bg-[#FAF9F6] border border-[#E8E2D8] rounded-full py-3 pl-11 pr-5 text-sm text-[#1F1F1F] placeholder:text-[#9A948B] outline-none focus:border-[#C88A32] focus:ring-2 focus:ring-[#C88A32]/10 transition" />

            </div>


            {/* Right Section */}
            <div className="flex items-center gap-4 sm:gap-6 ml-4">

                {/* Notification */}
                <button className="relative w-10 h-10 rounded-full hover:bg-[#F8F6F1] flex items-center justify-center text-[#5F5A53] transition">

                    <FiBell size={20} />

                    <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-red-500 border-2 border-white" />

                </button>


                {/* Profile */}
                <div className="flex items-center gap-3">

                    <div className="hidden sm:block text-right">
                        <p className="text-sm font-semibold text-[#1F1F1F]">
                            Sathishkumar
                        </p>

                        <p className="text-xs text-[#8A8175]">
                            Director
                        </p>
                    </div>


                    <div className="w-10 h-10 rounded-full bg-[#E9D5B5] flex items-center justify-center text-[#8B5514] font-bold">
                        S
                    </div>


                    <FiChevronDown
                        size={17}
                        className="hidden sm:block text-[#8A8175]"
                    />

                </div>

            </div>

        </header>
    );
}

export default Navbar;