difference(){
     union(){
        translate([15/2, 0, 0])
        cylinder(d=15, h=35);
        translate([-15/2, 0, 0])
        cylinder(d=15, h=35);
         translate([0, -0, 35/2]) 
         hull(){
            translate([-7.5, 0, 0])
            cylinder(d=10, h=35, center=true);
            translate([7.5, 0, 0])
            cylinder(d=10, h=35, center=true);
            
        }
    }
    // cut sharp edges
   translate([0, 8, 16]) 
    cube([30, 10, 30], true);
    translate([0, 1.2, 1])
    batterySpace();
    
    translate([0, -7.5, 14])
    rotate([0, 180, 0])
    boardSpace();
    translate([15/2, 0, 34])
    cube([12, 12, 2], true);
    translate([-15/2, 0, 34])
    cube([12, 12, 2], true);
}
translate([0, -4, 15])
cube([3, 1, 0], true);

 

module boardSpace(){
    translate([0, 2.5/2, 0])
    cube([17.5, 2.5, 29], true);
    translate([0, 3.2/2+4-3.2, 29/2-7]){
        hull(){
            translate([9/2-3.2/2, 0, 3.5])
            cylinder(d=3.2, h=7, center=true);
            translate([-9/2+3.2/2, 0, 3.5])
            cylinder(d=3.2, h=7, center=true);
            
        }
    }
}

module batterySpace(){
 union(){
        translate([14/2, 0, 0])
        hull(){
            cylinder(d=13, h=30.1);
            translate([0, 13/4, 15])
            cube([13, 13/2, 30.1], true);
            
        }
        translate([-14/2, 0, 0])
        hull(){
            cylinder(d=13, h=30.1);
           translate([0, 13/4, 15])
            cube([13, 13/2, 30.1], true);
            
        }
        translate([0, 2, 15])
        cube([15, 9, 30.1], true);
    }
}